-- Bertfinity: Sperren und Stufen IM Plugin (nicht nur im MCP-Server).
--
-- Warum hier: Der Server läuft unter dem Benutzerkonto, und jedes Programm mit
-- dem Token kann das Plugin direkt ansprechen. Darum entscheidet das Plugin
-- selbst, was es ausführt:
--   1. Gefährliche Aktionen gibt es gar nicht (aus DISPATCH entfernt).
--   2. Lesen geht immer. Alles andere nur, wenn
--      a) Bertfinity die Stufe „aendern“ in stufe.txt (im Plugin-Ordner) gesetzt hat,
--      b) Bertfinity für den geöffneten Katalog eine Sicherung eingetragen hat, die es gibt und die in
--         <Katalogordner>/Bertfinity-Sicherung-JJJJ-MM-TT/ liegt und auf .lrcat endet, und
--      c) der Mensch in Lightroom einmal je Lightroom-Sitzung und Freigabe „Erlauben“ geklickt hat.
--   3. Exporte nur nach ~/Pictures/Bertfinity Export (Unterordner nur als einfacher Name).
-- stufe.txt schreibt nur Bertfinity; ändert jemand sie, stellt Bertfinity sie wieder her.
-- Der Dialog in Lightroom (Punkt c) lässt sich nicht über Dateien umgehen.

local LrApplication = import 'LrApplication'
local LrDialogs = import 'LrDialogs'
local LrFileUtils = import 'LrFileUtils'
local LrPathUtils = import 'LrPathUtils'
local LrTasks = import 'LrTasks'

local Guard = {}

-- Eine Sicherung zählt nur, wenn sie so liegt, wie Bertfinity sie anlegt:
-- <Katalogordner>/Bertfinity-Sicherung-JJJJ-MM-TT/<Name>.lrcat, als Datei vorhanden.
local function backupValid(catalogPath, backup)
    if type(backup) ~= "string" or backup == "" then return false end
    if backup:find("/../", 1, true) or backup:find("/./", 1, true) then return false end
    if not backup:lower():match("%.lrcat$") then return false end
    local dir = LrPathUtils.parent(backup)
    if not dir then return false end
    if not LrPathUtils.leafName(dir):match("^Bertfinity%-Sicherung%-%d%d%d%d%-%d%d%-%d%d$") then return false end
    if LrPathUtils.parent(dir) ~= LrPathUtils.parent(catalogPath) then return false end
    return LrFileUtils.exists(backup) == "file"
end

-- Nur diese Aktionen lesen. Jede andere gilt als Änderung (auch künftige).
local READ_ACTIONS = {
    ping = true,
    search_photos = true,
    get_selected_photos = true,
    get_photo_metadata = true,
    get_photo_preview = true,
    get_photo_previews = true,
    find_duplicate_groups = true,
    get_photo_stats = true,
    get_ai_metadata = true,
    list_folders = true,
    get_folder_photos = true,
    list_collections = true,
    get_collection_photos = true,
    list_keywords = true,
    list_export_presets = true,
    summarize_develop_settings = true,
    list_develop_presets = true,
    get_develop_preset = true,
    compare_develop_presets = true,
    get_lens_blur = true,
    list_develop_snapshots = true,
    list_spots = true,
    list_masks = true,
    get_mask = true,
}
Guard.READ_ACTIONS = READ_ACTIONS

function Guard.isRead(action)
    return READ_ACTIONS[action] == true
end

local function trim(s)
    return (s:gsub("^%s+", ""):gsub("%s+$", ""))
end

-- stufe.txt: Zeilen „stufe=lesen|aendern“, „freigabe=<zufall>“ und je gesicherten
-- Katalog „sicherung=<katalog.lrcat>|<sicherungsdatei>“. Fehlt sie: lesen.
local function readStufe()
    local result = { stufe = "lesen", freigabe = nil, sicherungen = {} }
    local ok, path = pcall(function() return LrPathUtils.child(_PLUGIN.path, "stufe.txt") end)
    if not ok or not path then return result end
    local fh = io.open(path, "r")
    if not fh then return result end
    local content = fh:read("*a") or ""
    fh:close()
    for line in content:gmatch("[^\r\n]+") do
        local key, value = line:match("^%s*([%a]+)%s*=%s*(.-)%s*$")
        if key == "stufe" and (value == "lesen" or value == "aendern") then
            result.stufe = value
        elseif key == "freigabe" and value ~= "" then
            result.freigabe = value
        elseif key == "sicherung" then
            local catalog, backup = value:match("^(.-)|(.+)$")
            if catalog and backup then result.sicherungen[trim(catalog)] = trim(backup) end
        end
    end
    return result
end

-- Bestätigung durch den Menschen: gilt für eine Freigabe (Bertfinity würfelt sie bei
-- jedem Einschalten von „Ändern“ neu) und einen Katalog, bis Lightroom beendet wird.
local confirmed = { freigabe = nil, catalog = nil }
local asking = false

local function askUser(freigabe, catalogPath)
    if asking then return end
    asking = true
    LrTasks.startAsyncTask(function()
        local ok, answer = LrTasks.pcall(function()
            return LrDialogs.confirm(
                "Bertfinity möchte Änderungen in diesem Katalog machen",
                "Claude in Bertfinity hat eine Änderung angefragt (zum Beispiel Bewertung, Stichwörter oder Entwicklung). "
                    .. "Bertfinity hat den Katalog vorher gesichert. Löschen und Entfernen aus dem Katalog sind immer gesperrt.\n\n"
                    .. "Erlauben gilt, bis du Lightroom Classic beendest oder in Bertfinity „Ändern erlauben“ ausschaltest.\n\n"
                    .. "Katalog: " .. tostring(catalogPath),
                "Erlauben",
                "Nicht erlauben")
        end)
        if ok and answer == "ok" then
            confirmed.freigabe = freigabe
            confirmed.catalog = catalogPath
        end
        asking = false
    end)
end

-- Gibt nil zurück, wenn die Änderung laufen darf, sonst den Grund (für Claude, Englisch
-- wie die übrigen Fehlermeldungen des Plugins, mit deutschem Satz für den Nutzer).
function Guard.checkWrite(action)
    local st = readStufe()
    if st.stufe ~= "aendern" or not st.freigabe then
        confirmed.freigabe = nil
        confirmed.catalog = nil
        return "Refused by Bertfinity: Lightroom access is set to read only (\"Lesen\"). "
            .. "Do not try to work around this. Suggest the change as a develop preset or as steps instead, "
            .. "or tell the user: In Bertfinity, Menü Bertfinity > Lightroom Classic verbinden > „Ändern erlauben“."
    end
    local catalogPath
    local okCatalog = pcall(function() catalogPath = LrApplication.activeCatalog():getPath() end)
    if not okCatalog or type(catalogPath) ~= "string" then
        return "Refused by Bertfinity: could not determine the open catalog."
    end
    local backup = st.sicherungen[catalogPath]
    if not backupValid(catalogPath, backup) then
        return "Refused by Bertfinity: this catalog has no backup made by Bertfinity yet (" .. catalogPath .. "). "
            .. "Tell the user: Quit Lightroom Classic, then in Bertfinity switch „Ändern erlauben“ off and on again; Bertfinity backs up the catalog first."
    end
    if confirmed.freigabe ~= st.freigabe or confirmed.catalog ~= catalogPath then
        askUser(st.freigabe, catalogPath)
        return "Waiting for the user: Lightroom Classic now asks whether Bertfinity may change this catalog. "
            .. "Tell the user to answer the dialog in Lightroom Classic, then retry this call once. Nothing was changed."
    end
    return nil
end

-- ---------- Export nur in einen festen Ordner ----------

local EXPORT_FOLDER_NAME = "Bertfinity Export"

function Guard.exportRoot()
    return LrPathUtils.child(LrPathUtils.getStandardFilePath("pictures"), EXPORT_FOLDER_NAME)
end

-- sub: nil oder ein einfacher Ordnername (kein Pfad). Gibt den Zielordner zurück und legt ihn an.
function Guard.exportFolder(sub, argName)
    argName = argName or "destination"
    local root = Guard.exportRoot()
    local folder = root
    if sub ~= nil then
        if type(sub) ~= "string" then error(argName .. " must be a folder name") end
        local name = trim(sub)
        -- Älteres Verhalten der Werkzeuge: voller Pfad genau auf den Export-Ordner ist erlaubt.
        if name == root or name == root .. "/" then name = "" end
        if name ~= "" then
            if #name > 80 or name:find("[/\\:%z\1-\31]") or name == "." or name == ".." or name:sub(1, 1) == "." or name:sub(1, 1) == "~" then
                error(argName .. " must be a simple subfolder name inside ~/Pictures/" .. EXPORT_FOLDER_NAME
                    .. " (Bertfinity allows exports only there)")
            end
            folder = LrPathUtils.child(root, name)
        end
    end
    local existing = LrFileUtils.exists(folder)
    if existing == false then
        LrFileUtils.createAllDirectories(folder)
        existing = LrFileUtils.exists(folder)
    end
    if existing ~= "directory" then
        error("could not create export folder: " .. folder)
    end
    return folder
end

return Guard
